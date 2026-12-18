<?php

namespace MediaWiki\Extension\GlowThread\Special;

use MediaWiki\Extension\GlowThread\GlowThreadConfig;
use MediaWiki\Html\Html;
use MediaWiki\SpecialPage\SpecialPage;

/**
 * Special:GlowThread, the moderation hub. A shell for the ext.glowThread.admin app, which
 * routes the subpages (queue, settings, user/<name>, page/<title>) in the browser. Every
 * action goes through the Action API, which checks rights and blocks again.
 */
class SpecialGlowThread extends SpecialPage {

	private const RIGHT = 'glowthread-moderate';

	public function __construct( private readonly GlowThreadConfig $config ) {
		parent::__construct( 'GlowThread' );
	}

	/** @inheritDoc */
	public function getRestriction(): string {
		return self::RIGHT;
	}

	/**
	 * Listed as restricted on Special:SpecialPages even where anonymous users hold the right,
	 * which core's version would list as unrestricted.
	 * @inheritDoc
	 */
	public function isRestricted() {
		return true;
	}

	/** @inheritDoc */
	public function execute( $subPage ) {
		$this->setHeaders();
		$this->checkPermissions();
		$out = $this->getOutput();
		$authority = $this->getAuthority();
		$out->addModules( 'ext.glowThread.admin' );
		$themeClass = $this->config->getThemeClass();
		if ( $themeClass !== null ) {
			$out->addHtmlClasses( $themeClass );
		}
		$out->addJsConfigVars( 'wgGlowThreadAdmin', [
			'subPage' => (string)$subPage,
			'restBase' => $this->getConfig()->get( 'RestPath' ) . '/glowthread/v1',
			'canErase' => $authority->isAllowed( 'glowthread-erase' ),
			'canConfigure' => $authority->isAllowed( 'glowthread-configure' ),
		] );
		$out->addHTML( Html::rawElement(
			'div',
			[ 'id' => 'ext-glowthread-admin', 'class' => 'ext-glowthread-admin' ],
			// Wikitext (a link to the comment log), parsed and sanitized like any interface message
			Html::rawElement(
				'p',
				[ 'class' => 'ext-glowthread-admin-nojs' ],
				$this->msg( 'glowthread-special-nojs' )->parse()
			)
		) );
	}

	/** @inheritDoc */
	public function doesWrites() {
		return true;
	}

	/** @inheritDoc */
	protected function getGroupName() {
		return 'users';
	}
}
